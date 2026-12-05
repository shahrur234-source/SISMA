import React, { useEffect, useState } from 'react';
import { CheckCircle2, LogOut, RotateCcw, Save } from 'lucide-react';
import { AdminProfile } from '../types/sisma';
import { PushNotificationPanel } from './PushNotificationPanel';
import { ConfirmModal, UserAvatar } from './SharedUI';

interface SettingsViewProps {
  profile: AdminProfile;
  canEdit?: boolean;
  onUpdateProfile: (profile: AdminProfile) => void;
  onResetAllData: () => void;
  onLogout?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  canEdit = true,
  onUpdateProfile,
  onResetAllData,
  onLogout,
}) => {
  const [formData, setFormData] = useState<AdminProfile>(profile);
  const [savedNotice, setSavedNotice] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    setFormData(profile);
  }, [profile]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formData.name.trim() || !formData.organizationName.trim()) return;
    onUpdateProfile(formData);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-6 flex flex-col items-center text-center">
        <UserAvatar
          src={formData.avatarUrl}
          name={formData.name}
          sizeClass="w-24 h-24"
        />
        <h2 className="mt-4 text-lg font-bold text-[#222d32]">{formData.name}</h2>
        <p className="text-xs font-medium text-[#3c8dbc] mt-0.5">{formData.role}</p>
        <p className="text-xs text-slate-500 mt-2">{formData.organizationName}</p>
        <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
          Periode {formData.period}
        </p>

        <div className="w-full mt-6 pt-5 border-t border-slate-100 text-left space-y-2">
          {canEdit && (
            <>
              <p className="text-xs font-semibold text-slate-700">Pemulihan Data</p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Kembalikan seluruh data anggota, kegiatan, aset, dan buku tamu ke contoh awal.
              </p>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#dd4b39] bg-red-50 hover:bg-red-100 border border-red-200 rounded-sm transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset ke Data Awal</span>
              </button>
            </>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-sm transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar dari Akun</span>
            </button>
          )}
        </div>
      </section>

      <section className="lg:col-span-2 bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)]">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#222d32]">
            Pengaturan Akun &amp; Identitas Organisasi
          </h2>
        </div>

        {!canEdit && (
          <div className="px-5 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-[#367fa9]">
            Mode Lihat Saja (Akun Anggota) — hanya Pengurus yang dapat mengubah profil dan identitas organisasi.
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {savedNotice && (
            <div className="flex items-center gap-2 p-3 text-xs font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Perubahan profil dan identitas organisasi berhasil disimpan.</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Admin / Pengelola
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] disabled:bg-slate-50 disabled:text-slate-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Peran / Jabatan Sistem
              </label>
              <input
                type="text"
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] disabled:bg-slate-50 disabled:text-slate-600"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Organisasi
            </label>
            <input
              type="text"
              value={formData.organizationName}
              onChange={(e) =>
                setFormData({ ...formData, organizationName: e.target.value })
              }
              disabled={!canEdit}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] disabled:bg-slate-50 disabled:text-slate-600"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Periode Kepengurusan
              </label>
              <input
                type="text"
                value={formData.period}
                onChange={(e) => setFormData({ ...formData, period: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] disabled:bg-slate-50 disabled:text-slate-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email Resmi Organisasi
              </label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#3c8dbc] disabled:bg-slate-50 disabled:text-slate-600"
                required
              />
            </div>
          </div>

          {canEdit && (
            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#3c8dbc] hover:bg-[#367fa9] rounded-sm transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Pengaturan</span>
              </button>
            </div>
          )}
        </form>
      </section>

      <PushNotificationPanel userLabel={formData.name} canEdit={canEdit} />

      <ConfirmModal
        isOpen={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          onResetAllData();
          setSavedNotice(true);
          setTimeout(() => setSavedNotice(false), 3000);
        }}
        title="Reset Data Organisasi"
        message="Seluruh perubahan yang Anda buat akan dikembalikan ke data contoh awal SISMA. Lanjutkan?"
        confirmLabel="Ya, Reset Data"
      />
    </div>
  );
};
