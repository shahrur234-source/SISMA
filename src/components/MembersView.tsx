import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, Pencil, Search, Trash2, Upload, UserPlus } from 'lucide-react';
import { ORGANIZATION_DIVISIONS } from '../data/initialData';
import { MemberRecord, MemberStatus } from '../types/sisma';
import {
  ConfirmModal,
  formatIndonesianDate,
  MemberStatusText,
  Modal,
} from './SharedUI';

interface MembersViewProps {
  members: MemberRecord[];
  canEdit?: boolean;
  onAdd: (item: Omit<MemberRecord, 'id'>) => void;
  onUpdate: (updated: MemberRecord) => void;
  onDelete: (id: string) => void;
}

const EMPTY_FORM: Omit<MemberRecord, 'id'> = {
  nia: '',
  name: '',
  division: ORGANIZATION_DIVISIONS[0],
  position: 'Anggota Aktif',
  phone: '',
  email: '',
  joinedAt: new Date().toISOString().slice(0, 10),
  status: 'Aktif',
  arrearsAmount: 0,
  arrearsNote: '',
};

export const MembersView: React.FC<MembersViewProps> = ({
  members,
  canEdit = true,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | MemberStatus>('Semua');
  const [modalOpen, setModalOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadResultNotice, setUploadResultNotice] = useState('');
  const [editing, setEditing] = useState<MemberRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MemberRecord | null>(null);
  const [formData, setFormData] = useState<Omit<MemberRecord, 'id'>>(EMPTY_FORM);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      const matchesDiv = divisionFilter === 'Semua' || m.division === divisionFilter;
      const matchesStatus = statusFilter === 'Semua' || m.status === statusFilter;
      const matchesQuery =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.nia.toLowerCase().includes(q) ||
        m.position.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q);
      return matchesDiv && matchesStatus && matchesQuery;
    });
  }, [members, searchQuery, divisionFilter, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setFormData({
      ...EMPTY_FORM,
      nia: `2026.01.${String(members.length + 10).padStart(3, '0')}`,
    });
    setModalOpen(true);
  };

  const openEdit = (m: MemberRecord) => {
    setEditing(m);
    setFormData({
      nia: m.nia,
      name: m.name,
      division: m.division,
      position: m.position,
      phone: m.phone,
      email: m.email,
      joinedAt: m.joinedAt,
      status: m.status,
      arrearsAmount: m.arrearsAmount ?? 0,
      arrearsNote: m.arrearsNote ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.nia.trim()) return;
    if (editing) {
      onUpdate({ ...formData, id: editing.id });
    } else {
      onAdd(formData);
    }
    setModalOpen(false);
  };

  const downloadTemplate = () => {
    const csvContent = 'Nama Lengkap,Jabatan,Kontak\nAhmad Zaini,Koordinator Hadrah,081234567890\nSiti Aminah,Anggota Tim,085299887766';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'template_upload_anggota.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        setUploadResultNotice('File kosong atau format tidak valid.');
        return;
      }
      // Check header or parse rows
      let addedCount = 0;
      const today = new Date().toISOString().slice(0, 10);
      const year = today.slice(0, 4);

      for (let i = 1; i < lines.length; i++) {
        const row = lines[i];
        // Split by comma or semicolon
        const cols = row.split(/[,;]+/).map((c) => c.replace(/^["']|["']$/g, '').trim());
        const name = cols[0];
        const position = cols[1] || 'Anggota Majlis';
        const phone = cols[2] || '-';

        if (name) {
          const nextNum = String(members.length + addedCount + 1).padStart(3, '0');
          onAdd({
            nia: `HF.${year}.${nextNum}`,
            name,
            division: 'Pengurus Inti',
            position,
            phone,
            email: `${name.toLowerCase().replace(/[^a-z]/g, '')}@hijratulfata.org`,
            joinedAt: today,
            status: 'Aktif',
            arrearsAmount: 0,
            arrearsNote: '',
          });
          addedCount++;
        }
      }
      setUploadResultNotice(`Berhasil mengimpor ${addedCount} data anggota baru.`);
      window.setTimeout(() => {
        setUploadResultNotice('');
        setUploadModalOpen(false);
      }, 1500);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-4 py-3.5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-sm">
              {(['Semua', 'Aktif', 'Cuti', 'Alumni'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-white text-[#222d32] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              aria-label="Filter divisi"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            >
              <option value="Semua">Semua Divisi</option>
              {ORGANIZATION_DIVISIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIA, jabatan..."
                aria-label="Cari anggota"
                className="w-48 sm:w-56 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-4 h-4" />
              </span>
            </div>

            {canEdit && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUploadResultNotice('');
                    setUploadModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload Anggota</span>
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah Anggota</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#0c5da1]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat menambah atau mengubah data anggota.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-[#222d32]">
                <th className="py-2.5 px-4 whitespace-nowrap">NIA</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Nama Lengkap</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Jabatan</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                {canEdit && (
                  <th className="py-2.5 px-4 text-center whitespace-nowrap">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 5 : 4} className="py-12 px-4 text-center">
                    <p className="text-slate-600 font-medium">
                      Data anggota tidak ditemukan.
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={openCreate}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0f72c3] hover:bg-[#0c5da1] rounded-sm"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Daftarkan Anggota Baru</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {m.nia}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {m.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {m.position}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <MemberStatusText status={m.status} />
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            title="Edit"
                            aria-label={`Edit ${m.name}`}
                            className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
                            title="Hapus"
                            aria-label={`Hapus ${m.name}`}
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
        title={editing ? 'Edit Data Anggota' : 'Tambah Anggota Organisasi'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nomor Induk Anggota (NIA)
              </label>
              <input
                type="text"
                value={formData.nia}
                onChange={(e) => setFormData({ ...formData, nia: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status Keanggotaan
              </label>
              <select
                value={formData.status}
                onChange={(e) =>
                  setFormData({ ...formData, status: e.target.value as MemberStatus })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
              >
                <option value="Aktif">Aktif</option>
                <option value="Cuti">Cuti</option>
                <option value="Alumni">Alumni</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Lengkap
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value.toUpperCase() })
              }
              autoCapitalize="characters"
              placeholder="Nama lengkap anggota"
              className="w-full px-3 py-2 text-sm uppercase placeholder:normal-case border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Divisi
              </label>
              <select
                value={formData.division}
                onChange={(e) => setFormData({ ...formData, division: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm bg-white focus:outline-none focus:border-[#0f72c3]"
              >
                {ORGANIZATION_DIVISIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jabatan
              </label>
              <input
                type="text"
                value={formData.position}
                onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                placeholder="Contoh: Koordinator Divisi"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Telepon / WhatsApp
              </label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="0812-xxxx-xxxx"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Bergabung
              </label>
              <input
                type="date"
                value={formData.joinedAt}
                onChange={(e) => setFormData({ ...formData, joinedAt: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Alamat Email
            </label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="anggota@hijratulfata.org"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tunggakan Iuran (Rp)
              </label>
              <input
                type="number"
                min={0}
                step={5000}
                value={formData.arrearsAmount ?? 0}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    arrearsAmount: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Keterangan Tunggakan
              </label>
              <input
                type="text"
                value={formData.arrearsNote ?? ''}
                onChange={(e) =>
                  setFormData({ ...formData, arrearsNote: e.target.value })
                }
                placeholder="Contoh: Iuran Kas Des 2026"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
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
              {editing ? 'Simpan Perubahan' : 'Simpan Anggota'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        title="Upload Anggota via Format Excel / CSV"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {uploadResultNotice && (
            <div className="p-3 text-xs font-semibold text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm">
              {uploadResultNotice}
            </div>
          )}
          <div className="p-3 bg-sky-50 border border-sky-200 rounded-sm space-y-1.5 text-xs text-slate-700">
            <p className="font-semibold text-[#222d32]">Format Kolom Excel / CSV:</p>
            <p className="font-mono text-[11px] bg-white p-2 border border-sky-100 rounded">
              Nama Lengkap, Jabatan, Kontak
            </p>
            <p className="text-slate-500">
              * Divisi dan tanggal bergabung akan diatur secara otomatis oleh sistem. Anda dapat mengunduh templat di bawah ini.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <button
              type="button"
              onClick={downloadTemplate}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0c5da1] hover:bg-[#0f72c3] rounded-sm transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Unduh Templat Excel (.csv)</span>
            </button>
            <label className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" />
              <span>Pilih &amp; Unggah File</span>
              <input
                type="file"
                accept=".csv, .xlsx, .xls"
                onChange={handleExcelUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setUploadModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget.id);
        }}
        title="Hapus Data Anggota"
        message={`Apakah Anda yakin ingin menghapus anggota "${deleteTarget?.name}" (${deleteTarget?.nia})?`}
      />
    </div>
  );
};
