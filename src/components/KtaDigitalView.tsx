import React, { useMemo, useState } from 'react';
import { QrCode, Search, ShieldCheck, UserCheck } from 'lucide-react';
import { AdminProfile, MemberRecord } from '../types/sisma';
import { DigitalKtaCard } from './DigitalKtaModal';
import { getSavedUserAvatar } from './SharedUI';

interface KtaDigitalViewProps {
  profile: AdminProfile;
  members: MemberRecord[];
  canEdit?: boolean;
}

export const KtaDigitalView: React.FC<KtaDigitalViewProps> = ({
  profile,
  members,
  canEdit = false,
}) => {
  const ownMember = useMemo<MemberRecord>(() => {
    const emailLower = profile.email.trim().toLowerCase();
    const nameLower = profile.name.trim().toLowerCase();
    const matched =
      members.find((m) => m.email.trim().toLowerCase() === emailLower) ||
      members.find((m) => m.name.trim().toLowerCase() === nameLower);
    if (matched) return matched;
    return {
      id: 'SISMA-SELF-KTA',
      nia: canEdit ? 'PENGURUS-INTI' : 'ANGGOTA-SISMA',
      name: profile.name,
      division: 'Majlis Hijratulfata',
      position: profile.role,
      phone: '-',
      email: profile.email,
      joinedAt: '2024-01-01',
      status: 'Aktif',
    };
  }, [members, profile.email, profile.name, profile.role, canEdit]);

  const [selectedId, setSelectedId] = useState<string>('SELF');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.nia.toLowerCase().includes(q) ||
        m.division.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  const activeMember = useMemo(() => {
    if (!canEdit || selectedId === 'SELF') return ownMember;
    return members.find((m) => m.id === selectedId) || ownMember;
  }, [canEdit, selectedId, members, ownMember]);

  const activeAvatar = useMemo(() => {
    if (activeMember.id === ownMember.id) {
      return profile.avatarUrl || getSavedUserAvatar(activeMember.email) || '';
    }
    return getSavedUserAvatar(activeMember.email) || '';
  }, [activeMember, ownMember.id, profile.avatarUrl]);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <section className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3.5 border-b border-slate-200">
          <div className="flex items-start gap-2.5">
            <QrCode className="w-5 h-5 text-[#0c5da1] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-[#222d32]">
                Kartu Tanda Anggota (KTA) Digital
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {canEdit
                  ? 'Tampilkan KTA pribadi pengurus atau pilih anggota untuk cetak dan unduh.'
                  : 'Kartu identitas resmi keanggotaan Anda lengkap dengan kode QR verifikasi.'}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#008d4c] bg-emerald-50 border border-emerald-200 rounded-sm self-start sm:self-center shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Terverifikasi SISMA</span>
          </span>
        </div>

        {canEdit && members.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-sm">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Cari Anggota / NIA
              </label>
              <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#0f72c3]">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ketik nama, NIA, atau divisi..."
                  className="w-full px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
                <span className="px-2.5 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                  <Search className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                Pilih Pemilik KTA
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  aria-label="Pilih anggota untuk KTA Digital"
                  className="w-full px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#0f72c3]"
                >
                  <option value="SELF">
                    KTA Saya ({ownMember.name} · {ownMember.nia})
                  </option>
                  {filteredMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.nia} · {m.division})
                    </option>
                  ))}
                </select>
                {selectedId !== 'SELF' && (
                  <button
                    type="button"
                    onClick={() => setSelectedId('SELF')}
                    title="Kembali ke KTA Saya"
                    className="p-1.5 text-[#0c5da1] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-sm shrink-0 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <DigitalKtaCard
          member={activeMember}
          organizationName={profile.organizationName}
          period={profile.period}
          avatarUrl={activeAvatar}
        />
      </section>
    </div>
  );
};
